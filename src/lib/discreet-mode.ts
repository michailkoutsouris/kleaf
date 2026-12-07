// Discreet mode's notice and guards (docs/discreet-mode.md). The mode itself is a format: lib/formats.ts
// hides every amount. This file is what keeps documents, exports and dialogs with prices closed, and
// how anything on screen asks for the mode to be turned off.
import { isValidElement, type ReactNode } from "react";

import { toast } from "@/hooks/use-toast";
import { HIDDEN_MARK, isDiscreet } from "@/lib/formats";
import { t } from "@/lib/i18n";

const OFF_REQUEST = "discreetModeOffRequest";

/** Asks for discreet mode to be turned off: the top bar's switch opens its passphrase dialog. */
export const requestDiscreetOff = () => window.dispatchEvent(new Event(OFF_REQUEST));

export function onDiscreetOffRequest(listener: () => void): () => void {
  window.addEventListener(OFF_REQUEST, listener);
  return () => window.removeEventListener(OFF_REQUEST, listener);
}

let notice: { dismiss: () => void } | null = null;

/** Takes the notice off the screen: the mode was turned off. */
export const dismissDiscreetNotice = () => {
  notice?.dismiss();
  notice = null;
};

/** Says that discreet mode kept something closed, with the way to turn the mode off. One notice at a time. */
export function noteDiscreetModeBlocked() {
  dismissDiscreetNotice();
  notice = toast({
    variant: "info",
    title: t("Discreet mode is on"),
    description: t("Documents, exports and anything that shows prices stay closed while it is on."),
    actions: [{ label: t("Turn off discreet mode"), onClick: requestDiscreetOff }],
  });
}

/** True, having said so, while discreet mode is on: the first line of anything that makes a document or an export. */
export const blockedByDiscreetMode = (): boolean => isDiscreet() && (noteDiscreetModeBlocked(), true);

/** Whether `node` holds an amount discreet mode has hidden, looking into elements and their props. */
export function showsHiddenAmount(node: ReactNode | unknown, depth = 0): boolean {
  if (typeof node === "string") return node.includes(HIDDEN_MARK);
  if (!node || typeof node !== "object" || depth > 5) return false;
  if (Array.isArray(node)) return node.some((one) => showsHiddenAmount(one, depth + 1));
  const inside = isValidElement(node) ? node.props : Object.getPrototypeOf(node) === Object.prototype ? node : null;
  return inside ? Object.values(inside).some((one) => showsHiddenAmount(one, depth + 1)) : false;
}

/** Whether the dialog under `root` shows an amount or a price field. */
export const holdsPrices = (root: HTMLElement): boolean =>
  root.querySelector("[data-money-input]") !== null ||
  (root.textContent ?? "").includes(HIDDEN_MARK) ||
  Array.from(root.querySelectorAll<HTMLInputElement>("input")).some((input) => input.value.includes(HIDDEN_MARK));

// "$•••••", "+ ••••• USD": an element with no more text than this holds an amount and nothing else.
const STANDALONE = 16;

/**
 * While discreet mode is on, blurs every element whose whole text is a hidden amount, wherever a
 * page put it (index.css blurs `data-hidden-amount`). An amount inside a sentence keeps its dots
 * and the sentence stays readable. Returns what stops it.
 */
export function blurHiddenAmounts(): () => void {
  const check = (text: Node) => {
    const holder = text.parentElement;
    if (!holder) return;
    const whole = holder.textContent ?? "";
    const hidden = whole.includes(HIDDEN_MARK) && whole.trim().length <= STANDALONE;
    if (hidden !== holder.hasAttribute("data-hidden-amount")) holder.toggleAttribute("data-hidden-amount", hidden);
  };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) return check(node);
    const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text; text = texts.nextNode()) check(text);
  };
  walk(document.body);
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === "characterData") check(change.target);
      else change.addedNodes.forEach(walk);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
    for (const marked of document.querySelectorAll("[data-hidden-amount]")) marked.removeAttribute("data-hidden-amount");
  };
}

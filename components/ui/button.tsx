import Link from "next/link";
import type { ComponentProps, MouseEvent } from "react";
import { cx } from "@/lib/cx";

export type ButtonVariant = "primary" | "dark" | "ghost" | "approve" | "reject";
export type ButtonSize = "md" | "sm";

type ButtonStyle = { variant?: ButtonVariant; size?: ButtonSize };

// Every variant has a 1.5px border, so all are the same size. A transparent border still shows in
// forced-colors mode (Windows High Contrast), where background colors don't. A pending button
// (aria-disabled) looks like a disabled one. In forced colors that takes the GrayText system color:
// browsers give it to a disabled button's text and border, but not to an aria-disabled one's.
const BASE =
  "inline-flex items-center justify-center gap-2 rounded-full border-[1.5px] font-semibold " +
  "no-underline transition disabled:cursor-not-allowed disabled:opacity-60 disabled:grayscale " +
  "aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:grayscale " +
  "forced-colors:aria-disabled:border-[GrayText] forced-colors:aria-disabled:text-[GrayText]";

const VARIANTS: Record<ButtonVariant, string> = {
  /** Solid gold: the main call to action. */
  primary: "border-transparent bg-accent text-primary-dark hover:brightness-105",
  /** Outlined: other actions. */
  dark: "border-current bg-transparent text-white hover:bg-white/10",
  /** The same, in the text color around it. */
  ghost: "border-current bg-transparent text-inherit hover:bg-current/10",
  /** Moderation and admin: approve. */
  approve: "border-transparent bg-success text-primary-dark hover:brightness-110",
  /** Moderation and admin: reject or remove. */
  reject: "border-current bg-transparent text-danger hover:bg-danger-soft",
};

// 24px at each side. At a large text size on a phone it stops growing, so a long label still fits.
const SIZES: Record<ButtonSize, string> = {
  md: "px-[min(1.5rem,8vw)] py-2.75 text-body",
  sm: "px-4 py-1.75 text-small",
};

/** The button classes, for an element that isn't a `<button>` or a link. */
export function buttonClasses({ variant = "primary", size = "md" }: ButtonStyle = {}): string {
  return cx(BASE, VARIANTS[variant], SIZES[size]);
}

type ButtonProps = ButtonStyle &
  ComponentProps<"button"> & {
    /**
     * Its form is sending (`pending` from useActionState, useTransition or useFormStatus, so in
     * client components only). The button is announced as unavailable (aria-disabled) and ignores
     * presses, so the form isn't sent twice, but it keeps focus. A disabled button would lose it:
     * the browser moves focus to the page, and screen reader users lose their place.
     */
    pending?: boolean;
  };

/** A button. It's `type="button"` unless you say otherwise, so it never submits a form by accident. */
export function Button({
  variant,
  size,
  className,
  type = "button",
  pending,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      aria-disabled={pending || undefined}
      onClick={pending ? ignorePress : onClick}
      className={cx(buttonClasses({ variant, size }), className)}
      {...props}
    />
  );
}

/**
 * Cancels a press, which stops a submit button from sending its form. Enter in a text box sends a
 * form by pressing its first submit button, so this covers that too.
 */
export function ignorePress(event: MouseEvent<HTMLElement>) {
  event.preventDefault();
}

type ButtonLinkProps = ButtonStyle & ComponentProps<typeof Link>;

/** A link that looks like a button, for going somewhere ("Join", "Full calendar"). */
export function ButtonLink({ variant, size, className, ...props }: ButtonLinkProps) {
  return <Link className={cx(buttonClasses({ variant, size }), className)} {...props} />;
}

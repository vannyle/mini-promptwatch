/** Button styles shared by form buttons and link buttons. */
export function buttonClass(variant: "primary" | "secondary" | "danger" | "ghost" = "secondary", size: "sm" | "md" = "md"): string {
  const base =
    "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium disabled:opacity-50 disabled:pointer-events-none [&_svg]:shrink-0";
  const sizes = { sm: "h-7 px-2 text-xs", md: "h-8 px-3 text-[13px]" }[size];
  const styles = {
    primary: "bg-foreground text-surface hover:opacity-90",
    secondary: "border border-line bg-surface hover:bg-hover hover:border-line-strong",
    danger: "border border-line text-bad-fg hover:bg-bad-bg",
    ghost: "text-muted hover:bg-hover hover:text-foreground",
  }[variant];
  return `${base} ${sizes} ${styles}`;
}

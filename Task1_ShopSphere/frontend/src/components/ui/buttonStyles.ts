export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-forest text-canvas hover:bg-forest-hover border border-forest disabled:bg-forest/50 disabled:border-forest/50",
  secondary:
    "bg-bronze text-canvas hover:bg-bronze/90 border border-bronze disabled:opacity-50",
  outline:
    "bg-transparent text-ink border border-border hover:border-ink hover:bg-stone/50 disabled:opacity-50",
  ghost: "bg-transparent text-ink hover:bg-stone border border-transparent disabled:opacity-50",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "px-3.5 py-2 text-xs tracking-wide",
  md: "px-5 py-2.5 text-sm tracking-wide",
  lg: "px-7 py-3.5 text-sm tracking-wide",
};

export function buttonClasses({
  variant = "primary",
  size = "md",
  className = "",
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return `inline-flex items-center justify-center gap-2 rounded-sm font-medium transition-colors duration-200 cursor-pointer disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${className}`;
}

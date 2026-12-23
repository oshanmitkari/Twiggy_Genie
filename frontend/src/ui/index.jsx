// Small presentational building blocks on top of styles/components.css.
// They only render markup and classes: no data fetching, no app state.
import { useEffect, useId, useRef } from "react";
import Icon from "./Icon.jsx";

export { default as Icon, ICON_NAMES } from "./Icon.jsx";

const cx = (...parts) => parts.filter(Boolean).join(" ");

/**
 * variant: "primary" | "secondary" | "ghost" | "danger" | "link" | undefined (neutral)
 * size: "sm" | "lg" | undefined     block: full width     loading: shows spinner, blocks clicks
 * icon / iconRight: an Icon name
 */
export function Button({ variant, size, block, loading, icon, iconRight, className, children, type = "button", disabled, ...rest }) {
  const iconOnly = icon && !children;
  return (
    <button
      type={type}
      className={cx(variant, size, block && "block", iconOnly && "icon-btn", className)}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...rest}
    >
      {icon && <Icon name={icon} size={size === "sm" ? 16 : 18} />}
      {children}
      {iconRight && <Icon name={iconRight} size={size === "sm" ? 16 : 18} />}
    </button>
  );
}

/** tone: "primary" | "ok" | "warn" | "danger" | "info" | "solid" | undefined (neutral) */
export function Badge({ tone, icon, className, children, ...rest }) {
  return (
    <span className={cx("badge", tone, className)} {...rest}>
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  );
}

/** tone: "ok" | "warn" | "danger" | "primary"; label is read by screen readers */
export function StatusDot({ tone, label }) {
  return <span className={cx("status-dot", tone)} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

/** Indian food mark. type: "veg" | "nonveg" | "egg" */
export function VegMark({ type = "veg" }) {
  const label = { veg: "Vegetarian", nonveg: "Non-vegetarian", egg: "Contains egg" }[type] || type;
  return <span className={cx("dot", type !== "veg" && type)} role="img" aria-label={label} title={label} />;
}

const ALERT_ICON = { info: "info", success: "check-circle", warning: "alert-triangle", danger: "alert-circle" };

/** tone: "info" | "success" | "warning" | "danger". Danger and warning announce themselves. */
export function Alert({ tone = "info", title, children, className, action }) {
  const loud = tone === "danger" || tone === "warning";
  return (
    <div className={cx("alert", tone, className)} role={loud ? "alert" : "status"}>
      <Icon name={ALERT_ICON[tone]} size={18} />
      <div style={{ flex: 1 }}>
        {title && <strong className="alert-title">{title}</strong>}
        {children && <span className={title ? "alert-body" : undefined}>{children}</span>}
      </div>
      {action}
    </div>
  );
}

export function Spinner({ size, label = "Loading" }) {
  return <span className={cx("spinner", size)} role="status" aria-label={label} />;
}

export function Loading({ children = "Loading…" }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {children}
    </div>
  );
}

/** kind: "text" | "title" | "block"; width e.g. "70%" */
export function Skeleton({ kind = "text", width, height }) {
  return <span className={cx("skeleton", kind)} style={{ width, height }} aria-hidden="true" />;
}

export function EmptyState({ icon, title, children, actions, className }) {
  return (
    <div className={cx("empty", className)}>
      {icon && <span className="empty-icon"><Icon name={icon} size={22} /></span>}
      {title && <p className="empty-title">{title}</p>}
      {children && <p>{children}</p>}
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

/**
 * Accessible modal: role=dialog, labelled by its title, closes on Escape and
 * backdrop click (unless `dismissible` is false), keeps Tab inside, and puts
 * focus back where it was on close.
 */
export function Dialog({ open, title, onClose, dismissible = true, children, actions, className }) {
  const ref = useRef(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose; // inline handlers from the parent must not re-run the focus effect

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    const node = ref.current;
    const focusables = () => node?.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])');
    (focusables()?.[0] || node)?.focus();

    const onKey = (e) => {
      if (e.key === "Escape" && dismissible) { e.stopPropagation(); closeRef.current?.(); }
      if (e.key !== "Tab") return;
      const list = focusables();
      if (!list?.length) return;
      const first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [open, dismissible]);

  if (!open) return null;
  return (
    <div className="overlay" onMouseDown={(e) => { if (dismissible && e.target === e.currentTarget) onClose?.(); }}>
      <div ref={ref} className={cx("dialog", className)} role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined} tabIndex={-1}>
        {title && <h3 id={titleId} className="dialog-title">{title}</h3>}
        {children}
        {actions && <div className="dialog-actions">{actions}</div>}
      </div>
    </div>
  );
}

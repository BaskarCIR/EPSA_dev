import { forwardRef, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

const base =
  "block w-full min-w-0 resize-none border-0 bg-transparent p-0 outline-none ring-0 " +
  "rounded-[2px] hover:bg-sky-500/10 focus:bg-sky-500/10 focus:outline focus:outline-1 focus:outline-sky-500/60 " +
  "placeholder:text-neutral-400 placeholder:italic";

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  className?: string;
  style?: CSSProperties;
  ariaLabel: string;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  /** What to show while not being edited, e.g. with {{variables}} filled in. */
  display?: (value: string) => string;
}

/** Text that looks like the printed page but can be clicked and edited in place. */
export const EditableText = forwardRef<HTMLInputElement | HTMLTextAreaElement, Props>(function EditableText(
  { value, onChange, placeholder, maxLength, multiline, className, style, ariaLabel, onKeyDown, display },
  ref
) {
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const [editing, setEditing] = useState(false);
  const shown = !editing && display ? display(value) : value;
  const usesVariables = shown !== value;
  const focusProps = {
    onFocus: () => setEditing(true),
    onBlur: () => setEditing(false),
    title: usesVariables ? `${value}  (click to edit)` : undefined,
  };

  // Grow multi-line fields to fit their text. Font sizes follow the page scale
  // (a CSS variable), so measure again whenever the field's width changes too.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!multiline || !el) return;
    const fit = () => {
      el.style.height = "0px";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    let lastWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== lastWidth) {
        lastWidth = el.clientWidth;
        fit();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [multiline, shown, style?.fontSize]);

  if (multiline) {
    return (
      <textarea
        ref={(el) => {
          areaRef.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        rows={1}
        value={shown}
        {...focusProps}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={ariaLabel}
        spellCheck
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        className={cn(base, "overflow-hidden", className)}
        style={style}
      />
    );
  }
  return (
    <input
      ref={ref as React.Ref<HTMLInputElement>}
      value={shown}
      {...focusProps}
      maxLength={maxLength}
      placeholder={placeholder}
      aria-label={ariaLabel}
      spellCheck
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      className={cn(base, className)}
      style={style}
    />
  );
});

export default EditableText;

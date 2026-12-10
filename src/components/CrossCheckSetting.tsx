interface CrossCheckSettingProps {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}

export function CrossCheckSetting({ enabled, onChange }: CrossCheckSettingProps) {
  return (
    <label className="flex min-h-12 cursor-pointer items-start justify-between gap-4 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3">
      <span>
        <span className="block text-sm font-semibold">Cross-check</span>
        <span className="mt-1 block text-xs leading-relaxed text-[var(--muted)]">
          Review participant messages before everyone can see them.
        </span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label="Cross-check"
        checked={enabled}
        onChange={event => onChange(event.target.checked)}
        className="mt-1 size-5 shrink-0 accent-[var(--accent)]"
      />
    </label>
  );
}

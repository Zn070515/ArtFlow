import { Input } from "./Input.js";

/**
 * A date + time pair that stores the same `YYYY-MM-DDTHH:mm` value as a
 * datetime-local input. Chrome's segmented datetime field closes its picker on
 * month/time interaction and hides an unset day behind a "日" placeholder;
 * separate date and time fields keep those controls usable.
 */
export function DateTimeField({
  label,
  value,
  disabled = false,
  onChange,
  hint,
}: {
  readonly label: string;
  /** `YYYY-MM-DDTHH:mm`, or "" when unset. */
  readonly value: string;
  readonly disabled?: boolean;
  readonly onChange: (next: string) => void;
  readonly hint?: string;
}) {
  const [datePart = "", timePart = ""] = value.split("T");
  function update(nextDate: string, nextTime: string): void {
    if (nextDate === "") {
      onChange("");
      return;
    }
    onChange(`${nextDate}T${nextTime === "" ? "00:00" : nextTime}`);
  }
  return (
    <fieldset className="ui-field date-time-field">
      <legend className="ui-field__label">{label}</legend>
      <div className="date-time-field__inputs">
        <Input
          label="日期"
          aria-label={`${label}日期`}
          type="date"
          value={datePart}
          disabled={disabled}
          onChange={(event) => update(event.target.value, timePart)}
        />
        <Input
          label="时间"
          aria-label={`${label}时间`}
          type="time"
          value={timePart}
          disabled={disabled}
          onChange={(event) => update(datePart, event.target.value)}
        />
      </div>
      {hint === undefined ? null : <span className="ui-field__hint">{hint}</span>}
    </fieldset>
  );
}

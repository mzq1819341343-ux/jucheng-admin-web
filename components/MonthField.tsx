"use client";

import { useEffect, useState } from "react";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export default function MonthField({
  id,
  value,
  disabled,
  onCommit,
}: {
  id?: string;
  value: string;
  disabled?: boolean;
  onCommit: (month: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      className="month-field"
      value={text}
      disabled={disabled}
      maxLength={7}
      placeholder="2026-12"
      spellCheck={false}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, "").slice(0, 6);
        const next = digits.length > 4 ? digits.slice(0, 4) + "-" + digits.slice(4) : digits;
        setText(next);
        if (MONTH.test(next)) onCommit(next);
      }}
      onBlur={() => {
        if (!MONTH.test(text)) setText(value);
      }}
    />
  );
}

import React from "react";

// Wraps a screen so that NEW rows it saves (e.g. credit repayments) get the selected business day,
// not the computer's "today". Rows that already exist are never touched.
export function withBusinessDate(Comp, setterName) {
  return function WithBusinessDate(props) {
    const date = props.businessDay && props.businessDay.date;
    const rawSet = props[setterName];
    const currentRows = props.creditTransactions || [];
    const mark = (prev, arr) => {
      const known = new Set(prev.map((r) => r.id));
      return arr.map((r) => (known.has(r.id) ? r : { ...r, date }));
    };
    const stamped = (v) => (typeof v === "function" ? rawSet((prev) => mark(prev, v(prev))) : rawSet(mark(currentRows, v)));
    return <Comp {...props} {...{ [setterName]: date ? stamped : rawSet }} />;
  };
}

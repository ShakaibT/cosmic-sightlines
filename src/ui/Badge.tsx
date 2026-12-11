/** Visible marker for anything simplified, schematic, approximate or predicted (or independently checked), with a one-line note. */
export function Badge({ kind, note }: { kind: 'simplified' | 'schematic' | 'approximate' | 'prediction' | 'placeholder' | 'checked'; note: string }) {
  return (
    <span className={`badge badge-${kind}`} title={note}>
      <b>{kind}</b>
      <span>{note}</span>
    </span>
  );
}
